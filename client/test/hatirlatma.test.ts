import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ayniTekrar,
  ertelemeSecenekleri,
  hazirZamanlar,
  ilkZaman,
  sonraki,
  tamamla,
  tekrariTasi,
  tekrarMetni,
  tekrarSecenekleri,
  vadesiGelenler,
  type Bitis,
  type Hatirlatici,
  type Tekrar,
} from '../src/hatirlatma';

/** Yerel saatle an (ay 1'den). */
const an = (yil: number, ay: number, gun: number, saat = 9, dk = 0) => new Date(yil, ay - 1, gun, saat, dk).getTime();
const yaz = (t: number | null) => (t === null ? null : new Date(t).toString().slice(0, 21));
const DK = 60_000;

/** Serinin `adet` zamanı, başlangıçtan itibaren. */
function dizi(baslangic: number, tekrar: Tekrar, adet: number, bitis?: Bitis): (number | null)[] {
  const s: (number | null)[] = [];
  let t: number | null = baslangic - 1;
  for (let i = 0; i < adet; i++) {
    t = t === null ? null : sonraki({ baslangic, tekrar, bitis }, t);
    s.push(t);
  }
  return s;
}
const beklenen = (...z: (number | null)[]) => z.map(yaz);
const seri = (baslangic: number, tekrar: Tekrar, adet: number, bitis?: Bitis) => dizi(baslangic, tekrar, adet, bitis).map(yaz);

describe('tekrar: süreyle', () => {
  const b = an(2026, 12, 10, 9, 0);

  it('ilk zaman başlangıcın kendisidir, sonrakiler aralıkla gelir', () => {
    expect(seri(b, { t: 'aralik', dk: 30 }, 3)).toEqual(beklenen(b, b + 30 * DK, b + 60 * DK));
  });

  it('verilen an bir tekrar anıysa bir sonraki döner', () => {
    expect(sonraki({ baslangic: b, tekrar: { t: 'aralik', dk: 30 } }, b + 30 * DK)).toBe(b + 60 * DK);
    expect(sonraki({ baslangic: b, tekrar: { t: 'aralik', dk: 30 } }, b + 30 * DK - 1)).toBe(b + 30 * DK);
  });

  it('dakikada bir tekrar iki yıl sonra da başlangıcın hizasındadır', () => {
    const sonra = b + 2 * 365 * 24 * 60 * DK + 20_000;
    const t = sonraki({ baslangic: b, tekrar: { t: 'aralik', dk: 1 } }, sonra)!;
    expect((t - b) % DK).toBe(0);
    expect(t - sonra).toBe(40_000);
  });
});

describe('tekrar: gün ve hafta', () => {
  // 10 Aralık 2026 Perşembe.
  const b = an(2026, 12, 10);

  it('üç günde bir', () => {
    expect(seri(b, { t: 'gun', her: 3 }, 3)).toEqual(beklenen(b, an(2026, 12, 13), an(2026, 12, 16)));
    expect(yaz(sonraki({ baslangic: b, tekrar: { t: 'gun', her: 3 } }, an(2026, 12, 12, 23)))).toBe(yaz(an(2026, 12, 13)));
  });

  it('haftanın seçili günleri: başlangıçtan önceki gün atlanır', () => {
    expect(seri(b, { t: 'hafta', her: 1, gunler: [1, 3, 5] }, 4)).toEqual(
      beklenen(an(2026, 12, 11), an(2026, 12, 14), an(2026, 12, 16), an(2026, 12, 18)),
    );
  });

  it('başlangıç günü seçili günlerde değilse ilk zaman sonraki seçili gündür', () => {
    expect(seri(b, { t: 'hafta', her: 1, gunler: [2] }, 2)).toEqual(beklenen(an(2026, 12, 15), an(2026, 12, 22)));
  });

  it('iki haftada bir: hafta Pazartesi başlar, başlangıcın haftası birincidir', () => {
    // 13 Aralık 2026 Pazar: o haftanın Pazartesisi geçmiştir, sıradaki hafta iki hafta sonradır.
    expect(seri(an(2026, 12, 13), { t: 'hafta', her: 2, gunler: [1] }, 2)).toEqual(beklenen(an(2026, 12, 21), an(2027, 1, 4)));
    expect(seri(an(2026, 12, 13), { t: 'hafta', her: 2, gunler: [7] }, 2)).toEqual(beklenen(an(2026, 12, 13), an(2026, 12, 27)));
  });

  it('gün seçilmemişse başlangıcın günü sayılır', () => {
    expect(seri(b, { t: 'hafta', her: 1, gunler: [] }, 2)).toEqual(beklenen(b, an(2026, 12, 17)));
  });
});

describe('tekrar: ayın günü', () => {
  it('31, kısa ayda son güne düşer ve sonraki ayda yeniden 31 olur', () => {
    expect(seri(an(2027, 1, 31), { t: 'ay', her: 1, gun: 31 }, 4)).toEqual(
      beklenen(an(2027, 1, 31), an(2027, 2, 28), an(2027, 3, 31), an(2027, 4, 30)),
    );
  });

  it('iki ayda bir, 31 Aralık’tan', () => {
    expect(seri(an(2026, 12, 31), { t: 'ay', her: 2, gun: 31 }, 3)).toEqual(beklenen(an(2026, 12, 31), an(2027, 2, 28), an(2027, 4, 30)));
  });

  it('yılda bir 29 Şubat: artık olmayan yılda 28 Şubat', () => {
    expect(seri(an(2028, 2, 29), { t: 'ay', her: 12, gun: 29 }, 5)).toEqual(
      beklenen(an(2028, 2, 29), an(2029, 2, 28), an(2030, 2, 28), an(2031, 2, 28), an(2032, 2, 29)),
    );
  });

  it('gün başlangıçtan önceyse ilk zaman gelecek aydadır', () => {
    expect(seri(an(2026, 12, 10), { t: 'ay', her: 1, gun: 5 }, 2)).toEqual(beklenen(an(2027, 1, 5), an(2027, 2, 5)));
  });
});

describe('tekrar: ayın sıralı günü', () => {
  it('her ayın ilk cuması', () => {
    // Aralık 2026'nın ilk cuması 4'üdür: başlangıçtan önce kalır.
    expect(seri(an(2026, 12, 10), { t: 'ayGunu', her: 1, sira: 1, gun: 5 }, 3)).toEqual(
      beklenen(an(2027, 1, 1), an(2027, 2, 5), an(2027, 3, 5)),
    );
  });

  it('dört cuması olan ayda dördüncü cuma son cumadır', () => {
    const b = an(2027, 2, 1);
    expect(seri(b, { t: 'ayGunu', her: 1, sira: 4, gun: 5 }, 1)).toEqual(beklenen(an(2027, 2, 26)));
    expect(seri(b, { t: 'ayGunu', her: 1, sira: -1, gun: 5 }, 2)).toEqual(beklenen(an(2027, 2, 26), an(2027, 3, 26)));
  });

  it('ilk ve son iş günü hafta sonunu atlar', () => {
    // Mayıs 2027 Cumartesi başlar; Ocak 2027 Pazar biter.
    expect(seri(an(2027, 5, 1), { t: 'ayGunu', her: 1, sira: 1, gun: 'isgunu' }, 1)).toEqual(beklenen(an(2027, 5, 3)));
    expect(seri(an(2027, 1, 1), { t: 'ayGunu', her: 1, sira: -1, gun: 'isgunu' }, 2)).toEqual(beklenen(an(2027, 1, 29), an(2027, 2, 26)));
  });

  it('üç ayda bir, ayın ikinci salısı', () => {
    expect(seri(an(2027, 1, 1), { t: 'ayGunu', her: 3, sira: 2, gun: 2 }, 3)).toEqual(
      beklenen(an(2027, 1, 12), an(2027, 4, 13), an(2027, 7, 13)),
    );
  });
});

describe('tekrar: bitiş', () => {
  const b = an(2026, 12, 10);

  it('N kez: serinin ilk N zamanı', () => {
    expect(seri(b, { t: 'gun', her: 1 }, 2, { kez: 1 })).toEqual(beklenen(b, null));
    expect(seri(b, { t: 'gun', her: 1 }, 4, { kez: 3 })).toEqual(beklenen(b, an(2026, 12, 11), an(2026, 12, 12), null));
  });

  it('N kez, başlangıcın haftasında atlanan günü saymaz', () => {
    expect(seri(b, { t: 'hafta', her: 1, gunler: [1, 5] }, 4, { kez: 3 })).toEqual(
      beklenen(an(2026, 12, 11), an(2026, 12, 14), an(2026, 12, 18), null),
    );
  });

  it('kaçırılan tekrarlar da N’den düşer', () => {
    const k = { baslangic: b, tekrar: { t: 'gun', her: 1 } as const, bitis: { kez: 3 } };
    expect(yaz(sonraki(k, an(2026, 12, 11, 12)))).toBe(yaz(an(2026, 12, 12)));
    expect(sonraki(k, an(2026, 12, 12, 12))).toBeNull();
  });

  it('bitiş günü dahildir', () => {
    expect(seri(b, { t: 'gun', her: 1 }, 4, { tarih: '2026-12-12' })).toEqual(beklenen(b, an(2026, 12, 11), an(2026, 12, 12), null));
    expect(seri(b, { t: 'aralik', dk: 60 }, 16, { tarih: '2026-12-10' }).filter(Boolean)).toHaveLength(15);
  });
});

describe('tekrar: sağlamlık', () => {
  const KURALLAR: Tekrar[] = [
    { t: 'aralik', dk: 1 },
    { t: 'aralik', dk: 90 },
    { t: 'gun', her: 1 },
    { t: 'gun', her: 7 },
    { t: 'hafta', her: 1, gunler: [1, 2, 3, 4, 5] },
    { t: 'hafta', her: 3, gunler: [6, 7] },
    { t: 'ay', her: 1, gun: 31 },
    { t: 'ay', her: 12, gun: 29 },
    { t: 'ayGunu', her: 1, sira: -1, gun: 'isgunu' },
    { t: 'ayGunu', her: 2, sira: 4, gun: 7 },
  ];

  it('her kural 200 adımda kesin artar ve başlangıçtan önceye düşmez', () => {
    for (const tekrar of KURALLAR) {
      const b = an(2028, 2, 29, 23, 30);
      const z = dizi(b, tekrar, 200) as number[];
      expect(z[0]).toBeGreaterThanOrEqual(b);
      for (let i = 1; i < z.length; i++) expect(z[i]! > z[i - 1]!, `${JSON.stringify(tekrar)} adım ${i}`).toBe(true);
    }
  });

  it('uzak bir andan sorulunca adım adım gidilen zamanla aynı sonucu verir', () => {
    for (const tekrar of KURALLAR) {
      const b = an(2026, 12, 10);
      const z = dizi(b, tekrar, 120) as number[];
      expect(yaz(sonraki({ baslangic: b, tekrar }, z[118]! - 1)), JSON.stringify(tekrar)).toBe(yaz(z[118]!));
      expect(yaz(sonraki({ baslangic: b, tekrar }, z[118]!)), JSON.stringify(tekrar)).toBe(yaz(z[119]!));
    }
  });

  it('tekrar yoksa ya da zaman geçersizse null; sıfır aralık bir sayılır', () => {
    expect(sonraki({ baslangic: an(2026, 12, 10) }, 0)).toBeNull();
    expect(sonraki({ baslangic: Number.NaN, tekrar: { t: 'gun', her: 1 } }, 0)).toBeNull();
    expect(sonraki({ baslangic: 0, tekrar: { t: 'gun', her: 1 } }, Number.POSITIVE_INFINITY)).toBeNull();
    const b = an(2026, 12, 10);
    expect(yaz(sonraki({ baslangic: b, tekrar: { t: 'gun', her: 0 } }, b))).toBe(yaz(an(2026, 12, 11)));
    expect(sonraki({ baslangic: b, tekrar: { t: 'aralik', dk: 0 } }, b)).toBe(b + DK);
  });
});

describe('tekrar metni', () => {
  const b = an(2026, 12, 10);
  const metin = (tekrar: Tekrar, baslangic = b) => tekrarMetni({ baslangic, tekrar });

  it('süre, gün, hafta', () => {
    expect(metin({ t: 'aralik', dk: 1 })).toBe('Her dakika');
    expect(metin({ t: 'aralik', dk: 45 })).toBe('45 dakikada bir');
    expect(metin({ t: 'aralik', dk: 60 })).toBe('Her saat');
    expect(metin({ t: 'aralik', dk: 180 })).toBe('3 saatte bir');
    expect(metin({ t: 'gun', her: 1 })).toBe('Her gün');
    expect(metin({ t: 'gun', her: 3 })).toBe('3 günde bir');
    expect(metin({ t: 'hafta', her: 1, gunler: [5, 1] })).toBe('Her Pazartesi, Cuma');
    expect(metin({ t: 'hafta', her: 1, gunler: [1, 2, 3, 4, 5] })).toBe('Hafta içi her gün');
    expect(metin({ t: 'hafta', her: 1, gunler: [1, 2, 3, 4, 5, 6, 7] })).toBe('Her gün');
    expect(metin({ t: 'hafta', her: 2, gunler: [3] })).toBe('2 haftada bir Çarşamba');
  });

  it('ay ve yıl', () => {
    expect(metin({ t: 'ay', her: 1, gun: 15 })).toBe('Her ayın 15. günü');
    expect(metin({ t: 'ay', her: 1, gun: 31 })).toBe('Her ayın son günü');
    expect(metin({ t: 'ay', her: 3, gun: 1 })).toBe('3 ayda bir, ayın 1. günü');
    expect(metin({ t: 'ay', her: 12, gun: 15 }, an(2027, 3, 15))).toBe('Her yıl 15 Mart');
    expect(metin({ t: 'ay', her: 24, gun: 29 }, an(2028, 2, 29))).toBe('2 yılda bir 29 Şubat');
    expect(metin({ t: 'ay', her: 12, gun: 31 }, an(2027, 4, 30))).toBe('Her yıl Nisan ayının son günü');
    expect(metin({ t: 'ayGunu', her: 1, sira: 1, gun: 5 })).toBe('Her ayın ilk cuması');
    expect(metin({ t: 'ayGunu', her: 1, sira: -1, gun: 'isgunu' })).toBe('Her ayın son iş günü');
    expect(metin({ t: 'ayGunu', her: 2, sira: 2, gun: 2 })).toBe('2 ayda bir, ayın 2. salısı');
    // Yıllık tekrar başlangıcın ayında kalır: bu yılın günü geçtiyse ilk zaman gelecek yılın aynı ayındadır.
    expect(metin({ t: 'ayGunu', her: 12, sira: 1, gun: 1 })).toBe('Her yıl Aralık ayının ilk pazartesisi');
    expect(yaz(sonraki({ baslangic: b, tekrar: { t: 'ayGunu', her: 12, sira: 1, gun: 1 } }, b))).toBe(yaz(an(2027, 12, 6)));
  });
});

describe('ilk zaman ve tamamlama', () => {
  const temel = { id: 'a', baslik: 'x', onem: 'normal' as const, olusturma: 0 };

  it('tek seferlikte verilen zamandır; tekrarlıda geçmemiş ilk zamandır', () => {
    const b = an(2026, 12, 10);
    expect(ilkZaman({ baslangic: b }, b + DK)).toBe(b);
    expect(ilkZaman({ baslangic: b, tekrar: { t: 'gun', her: 1 } }, b - DK)).toBe(b);
    expect(yaz(ilkZaman({ baslangic: b, tekrar: { t: 'gun', her: 1 } }, b + DK))).toBe(yaz(an(2026, 12, 11)));
    expect(ilkZaman({ baslangic: b, tekrar: { t: 'gun', her: 1 }, bitis: { kez: 2 } }, an(2026, 12, 20))).toBeNull();
  });

  it('tek seferlik tamamlanır, erteleme kalkar', () => {
    const h: Hatirlatici = { ...temel, baslangic: 1000, zaman: 1000, ertelendi: 5000 };
    expect(tamamla(h, 2000)).toEqual({ ...temel, baslangic: 1000, zaman: 1000, tamamlandi: 2000 });
  });

  it('tekrarlı sıradaki zamana ilerler; aradaki kaçırılanlar birikmez', () => {
    const b = an(2026, 12, 10);
    const h: Hatirlatici = { ...temel, baslangic: b, zaman: b, tekrar: { t: 'gun', her: 1 }, ertelendi: b + DK };
    const s = tamamla(h, an(2026, 12, 13, 15));
    expect(yaz(s.zaman)).toBe(yaz(an(2026, 12, 14)));
    expect(s.ertelendi).toBeUndefined();
    expect(s.tamamlandi).toBeUndefined();
  });

  it('zamanından önce tamamlanan tekrar atlanır', () => {
    const b = an(2026, 12, 10);
    const h: Hatirlatici = { ...temel, baslangic: b, zaman: b, tekrar: { t: 'gun', her: 1 } };
    expect(yaz(tamamla(h, b - 60 * DK).zaman)).toBe(yaz(an(2026, 12, 11)));
  });

  it('serinin son tekrarı tamamlanınca hatırlatıcı tamamlanır', () => {
    const b = an(2026, 12, 10);
    const h: Hatirlatici = { ...temel, baslangic: b, zaman: an(2026, 12, 11), tekrar: { t: 'gun', her: 1 }, bitis: { kez: 2 } };
    expect(tamamla(h, an(2026, 12, 11, 10)).tamamlandi).toBe(an(2026, 12, 11, 10));
  });

  it('zamanı gelenler: acil önce, tamamlanan ve ertelenen yok', () => {
    const h = (id: string, ek: Partial<Hatirlatici>): Hatirlatici => ({ ...temel, id, baslangic: 0, zaman: 100, ...ek });
    const liste = [
      h('normal', { zaman: 50 }),
      h('acil', { onem: 'acil', zaman: 90 }),
      h('bitti', { tamamlandi: 60 }),
      h('ertelendi', { ertelendi: 500 }),
      h('ileride', { zaman: 300 }),
      h('onemli', { onem: 'onemli' }),
    ];
    expect(vadesiGelenler(liste, 200).map((x) => x.id)).toEqual(['acil', 'onemli', 'normal']);
  });
});

describe('tekrar seçicisi', () => {
  const adlar = (b: number) => tekrarSecenekleri(b).map((s) => s.ad);

  it('hazır seçenekler başlangıç gününden türer', () => {
    // 10 Aralık 2026 Perşembe: ayın 2. perşembesi.
    expect(adlar(an(2026, 12, 10))).toEqual([
      'Her gün',
      'Hafta içi her gün',
      'Her Perşembe',
      'Her ayın 10. günü',
      'Her ayın 2. perşembesi',
      'Her ayın ilk iş günü',
      'Her ayın son iş günü',
      'Her yıl 10 Aralık',
    ]);
    // 31 Aralık: ayın son günü ve son perşembesi (beşinci hafta "son" sayılır).
    expect(adlar(an(2026, 12, 31)).slice(3, 5)).toEqual(['Her ayın son günü', 'Her ayın son perşembesi']);
    // Seçeneklerin her biri başlangıçtan sonra gerçekten bir zaman üretir.
    for (const s of tekrarSecenekleri(an(2026, 12, 31))) expect(sonraki({ baslangic: an(2026, 12, 31), tekrar: s.tekrar }, an(2026, 12, 31))).not.toBeNull();
  });

  it('aynı kural alan ve gün sırasından bağımsız tanınır', () => {
    expect(ayniTekrar({ t: 'hafta', her: 1, gunler: [5, 1] }, { gunler: [1, 5], her: 1, t: 'hafta' })).toBe(true);
    expect(ayniTekrar({ t: 'hafta', her: 2, gunler: [1] }, { t: 'hafta', her: 1, gunler: [1] })).toBe(false);
    expect(ayniTekrar(undefined, undefined)).toBe(true);
    expect(ayniTekrar(undefined, { t: 'gun', her: 1 })).toBe(false);
  });

  it('başlangıç değişince günden türeyen hazır tekrar yeni günü izler, elle kurulan kalır', () => {
    const [persembe, cuma] = [an(2026, 12, 10), an(2026, 12, 11)];
    expect(tekrariTasi({ t: 'hafta', her: 1, gunler: [4] }, persembe, cuma)).toEqual({ t: 'hafta', her: 1, gunler: [5] });
    expect(tekrariTasi({ t: 'ay', her: 12, gun: 10 }, persembe, cuma)).toEqual({ t: 'ay', her: 12, gun: 11 });
    expect(tekrariTasi({ t: 'ayGunu', her: 1, sira: -1, gun: 'isgunu' }, persembe, cuma)).toEqual({ t: 'ayGunu', her: 1, sira: -1, gun: 'isgunu' });
    expect(tekrariTasi({ t: 'hafta', her: 2, gunler: [4] }, persembe, cuma)).toEqual({ t: 'hafta', her: 2, gunler: [4] });
    expect(tekrariTasi(undefined, persembe, cuma)).toBeUndefined();
  });
});

describe('hazır zamanlar', () => {
  const adlar = (s: { ad: string }[]) => s.map((x) => x.ad);

  it('erteleme: öğleden sonra yalnızca 14:00’ten önce; Pazartesi yarın değilse', () => {
    // 10 Aralık 2026 Perşembe.
    const sabah = an(2026, 12, 10, 10, 15);
    const e = ertelemeSecenekleri(sabah);
    expect(adlar(e)).toEqual(['5 dakika', '15 dakika', '1 saat', 'Öğleden sonra 14:00', 'Yarın 09:00', 'Pazartesi 09:00']);
    expect(e.map((x) => yaz(x.zaman))).toEqual(
      beklenen(sabah + 5 * DK, sabah + 15 * DK, sabah + 60 * DK, an(2026, 12, 10, 14), an(2026, 12, 11), an(2026, 12, 14)),
    );
    expect(adlar(ertelemeSecenekleri(an(2026, 12, 10, 14, 0)))).not.toContain('Öğleden sonra 14:00');
    // 13 Aralık Pazar: yarın zaten Pazartesi.
    expect(adlar(ertelemeSecenekleri(an(2026, 12, 13, 16)))).toEqual(['5 dakika', '15 dakika', '1 saat', 'Yarın 09:00']);
    // Pazartesi günü "Pazartesi" gelecek haftadır.
    expect(yaz(ertelemeSecenekleri(an(2026, 12, 14, 16)).at(-1)!.zaman)).toBe(yaz(an(2026, 12, 21)));
  });

  it('hızlı ekleme: süreler tam dakikaya yuvarlanır', () => {
    const simdi = an(2026, 12, 10, 10, 15) + 40_000;
    const h = hazirZamanlar(simdi);
    expect(adlar(h)).toEqual(['30 dk sonra', '1 saat sonra', 'Bugün 17:00', 'Yarın 09:00', 'Pazartesi 09:00']);
    expect(yaz(h[0]!.zaman)).toBe(yaz(an(2026, 12, 10, 10, 46)));
    expect(h[0]!.zaman % DK).toBe(0);
    expect(adlar(hazirZamanlar(an(2026, 12, 10, 17, 30)))).not.toContain('Bugün 17:00');
  });
});

describe('tekrar: yaz saati', () => {
  // Değişken silinince süreç eski dilime dönmüyor (Windows): dilim adıyla geri verilir, sonraki testler etkilenmesin.
  const eski = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  beforeAll(() => void (process.env.TZ = 'Europe/Berlin'));
  afterAll(() => void (process.env.TZ = eski));

  it('saat ileri alınan gece atlanan saat bir sonraki saate düşer, ertesi gün yerine döner', () => {
    // Berlin'de 28 Mart 2027 02:00–03:00 yoktur.
    expect(new Date(2027, 2, 28, 2, 30).getHours(), 'süreç TZ değişikliğini izlemiyor').toBe(3);
    const z = dizi(an(2027, 3, 27, 2, 30), { t: 'gun', her: 1 }, 3).map((t) => new Date(t!));
    expect(z.map((t) => `${t.getDate()} ${t.getHours()}:${t.getMinutes()}`)).toEqual(['27 2:30', '28 3:30', '29 2:30']);
  });

  it('saat geri alınan gece günlük tekrar bir kez gelir, süreli tekrar saati iki kez yaşar', () => {
    // Berlin'de 31 Ekim 2027 02:00–03:00 iki kez yaşanır.
    const z = dizi(an(2027, 10, 30, 2, 30), { t: 'gun', her: 1 }, 3).map((t) => new Date(t!));
    expect(z.map((t) => `${t.getDate()} ${t.getHours()}:${t.getMinutes()}`)).toEqual(['30 2:30', '31 2:30', '1 2:30']);
    const s = dizi(an(2027, 10, 31, 1, 30), { t: 'aralik', dk: 60 }, 4).map((t) => new Date(t!).getHours());
    expect(s).toEqual([1, 2, 2, 3]);
  });
});
