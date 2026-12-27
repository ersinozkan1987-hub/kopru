import { randomUUID } from 'node:crypto';
import { readFile, rename } from 'node:fs/promises';
import { z } from 'zod';
import {
  ilkZaman,
  siradaki,
  sonraki,
  tamamla as ilerlet,
  vadesiGeldi,
  vadesiGelenler,
  type Hatirlatici,
  type HatirlaticiGirdi,
} from '../hatirlatma';
import { atomikYaz, kilitliyseYineDene } from './atomik';
import { gunluk, hataMetni } from './gunluk';
import { yerelCoz, yerelSifrele } from './kripto';

/** Acil hatırlatıcı, tamamlanana ya da ertelenene dek bu aralıkla yeniden uyarır. */
export const ISRAR_MS = 5 * 60_000;
/** Zamanlayıcı en çok bu kadar bekler: bilgisayar uykudan dönünce ya da saati değişince bu süre içinde toparlanır. */
export const YOKLAMA_UST_MS = 30_000;
export const HATIRLATICI_UST = 1000;
/**
 * Silinen hatırlatıcının izi bu kadar tutulur: daha uzun kapalı kalan bilgisayarın oturumu zaten kapanır (60 gün).
 * İz, kapalıyken silineni bilmeyen bilgisayarın onu geri getirmesini önler.
 */
export const SILINEN_OMUR_MS = 60 * 24 * 60 * 60_000;
const SILINEN_UST = 5000;

/* ---------- Biçim denetimi: hem pencereden gelen istek hem diskteki kayıt ---------- */

/** 2200 yılına kadar bir an (epoch milisaniyesi). */
const Zaman = z.number().int().min(0).max(Date.UTC(2200, 0, 1));
const Her = z.number().int().min(1).max(1000);
const Gun = z.number().int().min(1).max(7);

const TekrarSema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('aralik'), dk: z.number().int().min(1).max(366 * 24 * 60) }),
  z.object({ t: z.literal('gun'), her: Her }),
  z.object({ t: z.literal('hafta'), her: Her, gunler: z.array(Gun).min(1).max(7) }),
  z.object({ t: z.literal('ay'), her: Her, gun: z.number().int().min(1).max(31) }),
  z.object({ t: z.literal('ayGunu'), her: Her, sira: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)]), gun: z.union([Gun, z.literal('isgunu')]) }),
]);

const BitisSema = z.union([z.object({ tarih: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), z.object({ kez: z.number().int().min(1).max(10_000) })]);

const GirdiSema = z.object({
  baslik: z.string().trim().min(1).max(200),
  not: z.string().trim().max(2000).optional(),
  onem: z.enum(['normal', 'onemli', 'acil']),
  baslangic: Zaman,
  tekrar: TekrarSema.optional(),
  bitis: BitisSema.optional(),
}) satisfies z.ZodType<HatirlaticiGirdi>;

const KayitSema = GirdiSema.extend({
  id: z.string().min(1).max(64),
  zaman: Zaman,
  ertelendi: Zaman.optional(),
  tamamlandi: Zaman.optional(),
  olusturma: Zaman,
  degisti: Zaman.optional(),
}) satisfies z.ZodType<Hatirlatici>;

const IzSema = z.object({ id: z.string().min(1).max(64), zaman: Zaman });

/** Diskteki dosya. 0.1.88'den önce yalnızca kayıt dizisiydi; o biçim de okunur. */
const DosyaSema = z.object({
  kayitlar: z.array(z.unknown()),
  silinenler: z.array(z.unknown()).default([]),
  gonderilecek: z.array(z.string().max(64)).default([]),
});

/** Hesabın öteki bilgisayarlarıyla eşitlenen değişiklik: kayıtlar ve silinenlerin izleri. */
export interface HatirlaticiDegisimi {
  kayitlar: Hatirlatici[];
  silinenler: { id: string; zaman: number }[];
}

/** Bellekteki ve dosyadaki durum: değişiklik önce kopyası üzerinde yapılır, yazma başarılıysa geçerli olur. */
interface Durum {
  liste: Hatirlatici[];
  /** Silinen hatırlatıcı → silinme anı. */
  silinenler: Map<string, number>;
  /** Bu bilgisayarda değişip henüz öteki bilgisayarlara gönderilmemiş (sunucu almamış) kayıt ve izler. */
  gonderilecek: Set<string>;
}

const sonDegisim = (h: Hatirlatici) => h.degisti ?? h.olusturma;
/** Alan sırasından bağımsız özet: aynı anda değişmiş iki kayıttan hangisinin geçerli olacağını her bilgisayar aynı seçer. */
const ozet = (h: Hatirlatici) => JSON.stringify(Object.entries(h).sort(([a], [b]) => (a < b ? -1 : 1)));
/** `a`, `b`'nin yerine geçer mi: son değişiklik geçerli; eşitse özeti büyük olan (eşit kayıt yerine geçmez). */
const yeniMi = (a: Hatirlatici, b: Hatirlatici) => sonDegisim(a) > sonDegisim(b) || (sonDegisim(a) === sonDegisim(b) && ozet(a) > ozet(b));

/** Biçime uyan kayıtlar; uymayanlar atlanır, sayısı günlüğe yazılır. */
function kayitlariAyikla(kayitlar: unknown[], nereden: string): Hatirlatici[] {
  const gecerli = kayitlar.flatMap((k): Hatirlatici[] => {
    const r = KayitSema.safeParse(k);
    return r.success ? [r.data] : [];
  });
  if (gecerli.length < kayitlar.length) gunluk(`${nereden}: ${kayitlar.length - gecerli.length} geçersiz hatırlatıcı atlandı`);
  return gecerli;
}

function izleriAyikla(izler: unknown[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const i of izler) {
    const r = IzSema.safeParse(i);
    if (r.success) m.set(r.data.id, Math.max(m.get(r.data.id) ?? 0, r.data.zaman));
  }
  return m;
}

/** İsteği denetler ve tek biçime getirir: boş not ve tekrarsız bitiş atılır, haftanın günleri sıralanır. */
function girdiCoz(ham: unknown): HatirlaticiGirdi {
  const g = GirdiSema.parse(ham);
  const tekrar = g.tekrar?.t === 'hafta' ? { ...g.tekrar, gunler: [...new Set(g.tekrar.gunler)].sort((a, b) => a - b) } : g.tekrar;
  return {
    baslik: g.baslik,
    ...(g.not ? { not: g.not } : {}),
    onem: g.onem,
    baslangic: g.baslangic,
    ...(tekrar ? { tekrar } : {}),
    ...(tekrar && g.bitis ? { bitis: g.bitis } : {}),
  };
}

/** Zamanlamanın (başlangıç, tekrar, bitiş) alan sırasından bağımsız özeti: değişmediyse bekleyen uyarıya dokunulmaz. */
const planAnahtari = (h: HatirlaticiGirdi) =>
  JSON.stringify([h.baslangic, h.tekrar ? Object.entries(h.tekrar).sort(([a], [b]) => (a < b ? -1 : 1)) : null, h.bitis ?? null]);

function zamaniBul(g: HatirlaticiGirdi, simdi: number): number {
  const z = ilkZaman(g, simdi);
  if (z === null) throw new Error('Bu tekrarın ileride kalan zamanı yok; başlangıcı ya da bitişi değiştirin.');
  return z;
}

function bul(liste: Hatirlatici[], id: unknown): Hatirlatici {
  const h = liste.find((x) => x.id === id);
  if (!h) throw new Error('Hatırlatıcı bulunamadı');
  return h;
}

export interface HatirlaticiBaglami {
  /** Zamanı gelenler (acil önce). `israr`: hepsi daha önce uyarılmış acil hatırlatıcıların yinelenen uyarısıdır. */
  uyar(liste: Hatirlatici[], israr: boolean): void;
  /** Liste ya da bir hatırlatıcının durumu değişti. */
  degisti(): void;
  simdi?: () => number;
  /** Zamanlayıcı; dönen işlev iptal eder (testte elle tetiklenir). */
  zamanla?: (f: () => void, ms: number) => () => void;
  /** Bu bilgisayarda değişiklik oldu: öteki bilgisayarlara gönderilecek (bkz. bekleyenDegisim). */
  esitle?(): void;
}

/**
 * Hesabın hatırlatıcıları: bu bilgisayarda yerel anahtarla şifreli tek dosyada durur, sunucuda tutulmaz. Her
 * değişiklik hesabın öteki bilgisayarlarına uçtan uca şifreli gider (bkz. bekleyenDegisim, birlestir); yeni ya da uzun
 * süre kapalı kalmış bilgisayar hepsini geçmiş paketiyle alır. İki bilgisayarda değişen kayıtta son değişiklik
 * geçerlidir. Zamanı geleni `uyar` ile bildirir (Cekirdek yalnızca Köprü'nün kullanıldığı bilgisayarda gösterir).
 * Uyarı durumu (kim, en son ne zaman uyarıldı) bellektedir: program yeniden açılınca zamanı geçmiş olanlar yeniden
 * uyarılır.
 */
export class Hatirlaticilar {
  private liste: Hatirlatici[] = [];
  private silinenler = new Map<string, number>();
  private gonderilecek = new Set<string>();
  private readonly sonUyari = new Map<string, number>();
  private yukleme: Promise<void> | null = null;
  /** Değişiklikler sırayla yürür: her biri listeyi dosyaya yazar, yazma başarılıysa bellekte de geçerli olur. */
  private sira: Promise<void> = Promise.resolve();
  private iptal: (() => void) | null = null;
  private kapali = false;
  private readonly simdi: () => number;
  private readonly zamanla: (f: () => void, ms: number) => () => void;

  constructor(
    private readonly yol: string,
    private readonly anahtar: string,
    private readonly b: HatirlaticiBaglami,
  ) {
    this.simdi = b.simdi ?? Date.now;
    this.zamanla =
      b.zamanla ??
      ((f, ms) => {
        // Bekleyen yoklama tek başına süreci açık tutmaz.
        const t = setTimeout(f, ms).unref();
        return () => clearTimeout(t);
      });
  }

  /** Dosyayı okur ve zamanlayıcıyı kurar (bir kez). Dosya okunamadıysa sonraki çağrı yeniden dener. */
  hazirla(): Promise<void> {
    return (this.yukleme ??= this.oku().then(
      () => this.yoklaVeKur(),
      (e) => {
        this.yukleme = null;
        throw e;
      },
    ));
  }

  private async oku() {
    let ham: string;
    try {
      ham = await kilitliyseYineDene(() => readFile(this.yol, 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
      // Dosya var ama şu an okunamıyor: boş listeyle sürülürse ilk kayıt eskilerin üzerine yazardı.
      gunluk(`hatırlatıcılar okunamadı: ${hataMetni(e)}`);
      throw new Error('Hatırlatıcılar şu an okunamıyor. Birkaç saniye sonra yeniden deneyin.', { cause: e });
    }
    let dosya: z.infer<typeof DosyaSema>;
    try {
      const veri: unknown = JSON.parse(yerelCoz(ham.trim(), this.anahtar));
      dosya = Array.isArray(veri) ? { kayitlar: veri, silinenler: [], gonderilecek: [] } : DosyaSema.parse(veri);
    } catch (e) {
      // Çözülemeyen dosya silinmez, kenara alınır; hatırlatıcılar boş listeyle çalışır.
      gunluk(`hatırlatıcı dosyası çözülemedi, kenara alındı: ${hataMetni(e)}`);
      await kilitliyseYineDene(() => rename(this.yol, `${this.yol}.bozuk`));
      return;
    }
    this.liste = kayitlariAyikla(dosya.kayitlar, 'hatırlatıcı dosyası');
    this.silinenler = izleriAyikla(dosya.silinenler);
    this.gonderilecek = new Set(dosya.gonderilecek);
  }

  async hepsi(): Promise<Hatirlatici[]> {
    await this.hazirla();
    return this.liste;
  }

  /** Zamanı gelmiş, bekleyen hatırlatıcıların sayısı (dosya henüz okunmadıysa sıfır). */
  vadesiGelenSayisi(): number {
    const simdi = this.simdi();
    return this.liste.filter((h) => vadesiGeldi(h, simdi)).length;
  }

  /** Yeni hatırlatıcı kurar; `id` verilirse onu düzenler. Hatırlatıcının kimliğini döndürür. */
  kaydet(ham: unknown, id?: unknown): Promise<string> {
    // Geçersiz girdi beklemeden reddedilir (hiçbir şey yazılmaz).
    const g = girdiCoz(ham);
    const yeniId = randomUUID();
    const yazildi = this.degistir((liste, simdi) => {
      if (id === undefined) {
        if (liste.length >= HATIRLATICI_UST) throw new Error(`En çok ${HATIRLATICI_UST} hatırlatıcı tutulabilir. Tamamlananları temizleyin.`);
        return [...liste, { ...g, id: yeniId, zaman: zamaniBul(g, simdi), olusturma: simdi }];
      }
      const eski = bul(liste, id);
      let yeni: Hatirlatici;
      if (planAnahtari(eski) === planAnahtari(g)) {
        // Yalnızca başlık, not ya da önem değişti: bekleyen zaman, erteleme ve tamamlanma korunur.
        const { baslik: _b, not: _n, onem: _o, ...durum } = eski;
        yeni = { ...durum, baslik: g.baslik, ...(g.not ? { not: g.not } : {}), onem: g.onem };
      } else {
        yeni = { ...g, id: eski.id, zaman: zamaniBul(g, simdi), olusturma: eski.olusturma };
        this.sonUyari.delete(eski.id);
      }
      return liste.map((h) => (h === eski ? yeni : h));
    });
    // Düzenlenen kayıt `bul` ile bulundu: kimlik o kaydınkiyle aynıdır.
    return yazildi.then(() => (id === undefined ? yeniId : (id as string)));
  }

  sil(ham: unknown): Promise<void> {
    const idler = new Set(z.array(z.string().max(64)).max(HATIRLATICI_UST).parse(ham));
    return this.degistir((liste) => {
      for (const id of idler) this.sonUyari.delete(id);
      return liste.filter((h) => !idler.has(h.id));
    });
  }

  /**
   * Tamamlar (tekrarlıda sıradaki zamana ilerletir); `geriAl`: tamamlanmışı yeniden bekleyene çevirir. `zaman`:
   * kullanıcının gördüğü kaydın zamanı. Kayıt artık o zamanda değilse istek o tekrar için değildir, yok sayılır: çift
   * tıklama bir sonraki tekrarı da tamamlamasın.
   */
  tamamla(id: unknown, zaman: unknown, geriAl?: unknown): Promise<void> {
    const gorulen = Zaman.parse(zaman);
    return this.degistir((liste, simdi) => {
      const eski = bul(liste, id);
      if (eski.zaman !== gorulen || (eski.tamamlandi !== undefined) !== (geriAl === true)) return liste;
      let yeni: Hatirlatici;
      if (geriAl === true) {
        const { tamamlandi: _, ...h } = eski;
        yeni = h;
        // Zamanı geçmiş olarak geri gelir: listede "zamanı geldi" görünür, yeniden bildirim çıkmaz (acilse ısrar sürer).
        this.sonUyari.set(eski.id, simdi);
      } else {
        yeni = ilerlet(eski, simdi);
        this.sonUyari.delete(eski.id);
      }
      return liste.map((h) => (h === eski ? yeni : h));
    });
  }

  /** Bekleyen uyarıyı `zaman`a erteler; tekrarlıda o zamana kadarki tekrarlar uyarmaz. */
  ertele(id: unknown, zaman: unknown): Promise<void> {
    const ertelendi = Zaman.parse(zaman);
    return this.degistir((liste) => {
      const eski = bul(liste, id);
      if (eski.tamamlandi !== undefined) throw new Error('Tamamlanmış hatırlatıcı ertelenemez');
      this.sonUyari.delete(eski.id);
      return liste.map((h) => (h === eski ? { ...eski, ertelendi } : h));
    });
  }

  /**
   * Bu bilgisayar yeniden Köprü'nün kullanıldığı bilgisayar oldu: uyarı durumu sıfırlanır, zamanı gelmiş hatırlatıcılar
   * burada bir kez daha uyarır (öteki bilgisayar kullanılırken buradaki uyarılar gösterilmedi).
   */
  uyarilariYenile() {
    this.sonUyari.clear();
    if (this.yukleme) this.yoklaVeKur();
  }

  /**
   * Hesabın öteki bilgisayarından gelen hatırlatıcıları ve silinenlerin izlerini bu listeyle birleştirir; yeni eklenen
   * kayıt sayısını döndürür. Her kayıt diskteki kayıt gibi denetlenir, geçersizi atlanır. Aynı kayıtta son değişiklik
   * geçerlidir; silinmeden sonra değişmiş kayıt kalır, silinmeden önce değişmiş olan düşer. Gelen değişiklik geri
   * gönderilmez. Üst sınıra sığmayan yeni kayıtlardan önce tamamlanmış olanlar bırakılır. Zamanı değişen kaydın uyarı
   * durumu sıfırlanır.
   */
  birlestir(ham: { kayitlar?: unknown; silinenler?: unknown }): Promise<number> {
    const kayitlar = kayitlariAyikla(z.array(z.unknown()).max(HATIRLATICI_UST * 2).parse(ham.kayitlar ?? []), 'gelen hatırlatıcılar');
    const izler = izleriAyikla(z.array(z.unknown()).max(SILINEN_UST * 2).parse(ham.silinenler ?? []));
    // Bekleyenler önce (sıralama kararlıdır): üst sınırda tamamlanmış olanlar dışarıda kalır.
    kayitlar.sort((a, b) => Number(a.tamamlandi !== undefined) - Number(b.tamamlandi !== undefined));
    let eklenen = 0;
    return this.yaz((d) => {
      const harita = new Map(d.liste.map((h) => [h.id, h]));
      let degisti = false;
      for (const [id, zaman] of izler) {
        const yerel = harita.get(id);
        if (yerel && sonDegisim(yerel) > zaman) continue;
        // Bu bilgisayarda hiç olmamış kaydın izi de tutulur: daha eski hâli sonradan gelirse geri gelmez.
        if ((d.silinenler.get(id) ?? -1) < zaman) {
          d.silinenler.set(id, zaman);
          degisti = true;
        }
        if (!yerel) continue;
        harita.delete(id);
        d.gonderilecek.delete(id);
        this.sonUyari.delete(id);
        degisti = true;
      }
      eklenen = 0;
      for (const h of kayitlar) {
        const iz = d.silinenler.get(h.id);
        if (iz !== undefined && iz >= sonDegisim(h)) continue;
        const yerel = harita.get(h.id);
        if (yerel ? !yeniMi(h, yerel) : harita.size >= HATIRLATICI_UST) continue;
        if (!yerel) eklenen++;
        else if (yerel.zaman !== h.zaman || yerel.ertelendi !== h.ertelendi || yerel.tamamlandi !== h.tamamlandi) this.sonUyari.delete(h.id);
        harita.set(h.id, h);
        d.silinenler.delete(h.id);
        d.gonderilecek.delete(h.id);
        degisti = true;
      }
      return degisti ? { ...d, liste: [...harita.values()] } : null;
    }).then(() => eklenen);
  }

  /** Bütün hatırlatıcılar ve silinenlerin izleri: yeni ya da uzun süre kapalı kalmış bilgisayara geçmiş paketiyle gider. */
  async hepsiniVer(): Promise<HatirlaticiDegisimi> {
    await this.hazirla();
    return { kayitlar: this.liste, silinenler: [...this.silinenler].map(([id, zaman]) => ({ id, zaman })) };
  }

  /** Öteki bilgisayarlara henüz gitmemiş değişiklikler; yoksa null. Sunucu alınca `gonderildi` ile düşülür. */
  bekleyenDegisim(): HatirlaticiDegisimi | null {
    if (this.gonderilecek.size === 0) return null;
    const kayitlar = this.liste.filter((h) => this.gonderilecek.has(h.id));
    const olan = new Set(kayitlar.map((h) => h.id));
    const silinenler = [...this.gonderilecek].flatMap((id) => {
      const zaman = this.silinenler.get(id);
      return zaman === undefined || olan.has(id) ? [] : [{ id, zaman }];
    });
    return { kayitlar, silinenler };
  }

  /** Gönderilen değişikliği sunucu aldı: o arada yeniden değişmemiş olanlar artık gönderilmez. */
  gonderildi(giden: HatirlaticiDegisimi): Promise<void> {
    return this.yaz((d) => {
      const simdiki = new Map(d.liste.map((h) => [h.id, h]));
      let degisti = false;
      for (const h of giden.kayitlar) {
        const s = simdiki.get(h.id);
        if (s && sonDegisim(s) === sonDegisim(h) && d.gonderilecek.delete(h.id)) degisti = true;
      }
      for (const i of giden.silinenler) if (!simdiki.has(i.id) && d.silinenler.get(i.id) === i.zaman && d.gonderilecek.delete(i.id)) degisti = true;
      return degisti ? d : null;
    });
  }

  /**
   * `f`, yazmadan hemen önce o anki listeyle çalışır; aynı listeyi döndürürse hiçbir şey yazılmaz. Değişen kayda son
   * değişiklik anı yazılır, silinenin izi tutulur; ikisi de öteki bilgisayarlara gönderilmek üzere işaretlenir.
   * Değişiklik, üstüne yapıldığı hâlden her zaman yenidir: bu bilgisayarın saati geri, ötekininki ileri olsa da
   * kullanıcının son düzenlemesi (silmesi) iki bilgisayarda da geçerli olur.
   */
  private degistir(f: (liste: Hatirlatici[], simdi: number) => Hatirlatici[]): Promise<void> {
    return this.yaz((d, simdi) => {
      const yeni = f(d.liste, simdi);
      if (yeni === d.liste) return null;
      const eski = new Map(d.liste.map((h) => [h.id, h]));
      const kalan = new Set<string>();
      const liste = yeni.map((h) => {
        kalan.add(h.id);
        const onceki = eski.get(h.id);
        if (onceki === h) return h;
        d.gonderilecek.add(h.id);
        d.silinenler.delete(h.id);
        return { ...h, degisti: onceki ? Math.max(simdi, sonDegisim(onceki) + 1) : simdi };
      });
      for (const [id, onceki] of eski)
        if (!kalan.has(id)) {
          d.silinenler.set(id, Math.max(simdi, sonDegisim(onceki)));
          d.gonderilecek.add(id);
        }
      return { ...d, liste };
    }, true);
  }

  /**
   * Değişiklikler sırayla yürür: `f` durumun kopyasıyla çalışır (null: değişiklik yok), sonuç dosyaya yazılır, yazma
   * başarılıysa bellekte de geçerli olur. `yerel`: değişiklik bu bilgisayarda yapıldı, öteki bilgisayarlara gidecek.
   */
  private yaz(f: (d: Durum, simdi: number) => Durum | null, yerel = false): Promise<void> {
    return (this.sira = this.sira
      .catch(() => {})
      .then(async () => {
        await this.hazirla();
        if (this.kapali) throw new Error('Oturum kapalı');
        const simdi = this.simdi();
        const d = f({ liste: this.liste, silinenler: new Map(this.silinenler), gonderilecek: new Set(this.gonderilecek) }, simdi);
        if (!d) return;
        // Eski izler düşer; en çok SILINEN_UST iz kalır (en yenileri).
        const izler = [...d.silinenler].filter(([, z]) => simdi - z < SILINEN_OMUR_MS).sort((a, b) => b[1] - a[1]).slice(0, SILINEN_UST);
        const silinenler = new Map(izler);
        const olan = new Set(d.liste.map((h) => h.id));
        const gonderilecek = new Set([...d.gonderilecek].filter((id) => silinenler.has(id) || olan.has(id)));
        const dosya = { kayitlar: d.liste, silinenler: izler.map(([id, zaman]) => ({ id, zaman })), gonderilecek: [...gonderilecek] };
        await atomikYaz(this.yol, yerelSifrele(JSON.stringify(dosya), this.anahtar));
        const listeDegisti = d.liste !== this.liste;
        this.liste = d.liste;
        this.silinenler = silinenler;
        this.gonderilecek = gonderilecek;
        if (listeDegisti) {
          this.b.degisti();
          this.yoklaVeKur();
        }
        if (yerel && gonderilecek.size > 0) this.b.esitle?.();
      }));
  }

  /** Zamanlayıcıyı durdurur ve süren yazmayı bekler; sonrasında dosyaya dokunulmaz (hesap kaldırılırken dosya silinir). */
  async kapat(): Promise<void> {
    this.kapali = true;
    this.iptal?.();
    this.iptal = null;
    await this.yukleme?.catch(() => {});
    await this.sira.catch(() => {});
  }

  private yoklaVeKur() {
    this.iptal?.();
    this.iptal = null;
    if (this.kapali) return;
    let bekle = YOKLAMA_UST_MS;
    try {
      bekle = Math.min(bekle, this.yokla());
    } catch (e) {
      gunluk(`hatırlatıcı yoklaması: ${hataMetni(e)}`);
    }
    this.iptal = this.zamanla(() => this.yoklaVeKur(), Math.max(bekle, 0));
  }

  /**
   * Zamanı gelenleri uyarır; bir sonraki olaya (vade, ısrar, yeni tekrar) kalan süreyi döndürür. Bekleyen bir
   * hatırlatıcı şu durumlarda uyarır: hiç uyarılmadıysa, tekrarlıysa ve son uyarıdan beri yeni bir tekrar zamanı
   * geldiyse, acilse ve son uyarıdan beri ısrar süresi geçtiyse.
   */
  private yokla(): number {
    const simdi = this.simdi();
    const yeni: Hatirlatici[] = [];
    const israr: Hatirlatici[] = [];
    let enYakin = Number.POSITIVE_INFINITY;
    for (const h of this.liste) {
      if (h.tamamlandi !== undefined) continue;
      if (siradaki(h) > simdi) {
        enYakin = Math.min(enYakin, siradaki(h));
        continue;
      }
      let son = this.sonUyari.get(h.id);
      // Saat geri alınmışsa eski uyarı "gelecekte" kalır: hiç uyarılmamış sayılır.
      if (son !== undefined && son > simdi) son = undefined;
      const tekrarAni = son === undefined ? null : sonraki(h, Math.max(son, h.zaman));
      if (son === undefined || (tekrarAni !== null && tekrarAni <= simdi)) yeni.push(h);
      else if (h.onem === 'acil' && simdi - son >= ISRAR_MS) israr.push(h);
      else {
        enYakin = Math.min(enYakin, tekrarAni ?? enYakin, h.onem === 'acil' ? son + ISRAR_MS : enYakin);
        continue;
      }
      this.sonUyari.set(h.id, simdi);
      enYakin = Math.min(enYakin, sonraki(h, Math.max(simdi, h.zaman)) ?? enYakin, h.onem === 'acil' ? simdi + ISRAR_MS : enYakin);
    }
    if (yeni.length + israr.length > 0) this.b.uyar(vadesiGelenler([...yeni, ...israr], simdi), yeni.length === 0);
    return enYakin - simdi;
  }
}
