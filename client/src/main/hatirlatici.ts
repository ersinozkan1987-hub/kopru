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
}) satisfies z.ZodType<Hatirlatici>;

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
}

/**
 * Bu bilgisayarın hatırlatıcıları: yerel anahtarla şifreli tek dosyada durur, sunucuda tutulmaz (yalnızca yeni
 * bilgisayara taşınırken geçmiş paketinin içinde, uçtan uca şifreli gider; bkz. `iceAl`). Zamanı geleni
 * `uyar` ile bildirir. Uyarı durumu (kim, en son ne zaman uyarıldı) bellektedir: program yeniden açılınca zamanı
 * geçmiş olanlar yeniden uyarılır.
 */
export class Hatirlaticilar {
  private liste: Hatirlatici[] = [];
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
      throw new Error('Hatırlatıcılar şu an okunamıyor. Birkaç saniye sonra yeniden deneyin.');
    }
    let kayitlar: unknown[];
    try {
      const veri: unknown = JSON.parse(yerelCoz(ham.trim(), this.anahtar));
      if (!Array.isArray(veri)) throw new Error('liste değil');
      kayitlar = veri;
    } catch (e) {
      // Çözülemeyen dosya silinmez, kenara alınır; hatırlatıcılar boş listeyle çalışır.
      gunluk(`hatırlatıcı dosyası çözülemedi, kenara alındı: ${hataMetni(e)}`);
      await kilitliyseYineDene(() => rename(this.yol, `${this.yol}.bozuk`));
      return;
    }
    const gecerli = kayitlar.flatMap((k): Hatirlatici[] => {
      const r = KayitSema.safeParse(k);
      return r.success ? [r.data] : [];
    });
    if (gecerli.length < kayitlar.length) gunluk(`hatırlatıcı dosyasında ${kayitlar.length - gecerli.length} geçersiz kayıt atlandı`);
    this.liste = gecerli;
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

  /** Tamamlar (tekrarlıda sıradaki zamana ilerletir); `geriAl`: tamamlanmışı yeniden bekleyene çevirir. */
  tamamla(id: unknown, geriAl?: unknown): Promise<void> {
    return this.degistir((liste, simdi) => {
      const eski = bul(liste, id);
      if ((eski.tamamlandi !== undefined) !== (geriAl === true)) return liste;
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
   * Taşınılan eski bilgisayardan gelen hatırlatıcıları ekler; eklenen sayısını döndürür. Her kayıt diskteki kayıt gibi
   * denetlenir, geçersizi atlanır. Bu bilgisayarda zaten olan (aynı kimlikli) eklenmez: paket yeniden gönderilirse
   * iki kez gelmez. Üst sınıra sığmayanlardan önce tamamlanmış olanlar bırakılır. Uyarı durumu taşınmaz: zamanı
   * geçmiş olanlar bu bilgisayarda yeniden uyarır.
   */
  iceAl(ham: unknown): Promise<number> {
    const kayitlar = z.array(z.unknown()).max(HATIRLATICI_UST * 2).parse(ham);
    const gecerli = kayitlar.flatMap((k): Hatirlatici[] => {
      const r = KayitSema.safeParse(k);
      return r.success ? [r.data] : [];
    });
    if (gecerli.length < kayitlar.length) gunluk(`taşınan hatırlatıcılardan ${kayitlar.length - gecerli.length} geçersiz kayıt atlandı`);
    let eklenen = 0;
    return this.degistir((liste) => {
      const olan = new Set(liste.map((h) => h.id));
      const gelen: Hatirlatici[] = [];
      for (const h of gecerli) if (!olan.has(h.id)) (olan.add(h.id), gelen.push(h));
      // Bekleyenler önce (sıralama kararlıdır: kendi aralarında geldikleri sırada kalırlar).
      gelen.sort((a, b) => Number(a.tamamlandi !== undefined) - Number(b.tamamlandi !== undefined));
      const yeni = gelen.slice(0, Math.max(0, HATIRLATICI_UST - liste.length));
      eklenen = yeni.length;
      return yeni.length === 0 ? liste : [...liste, ...yeni];
    }).then(() => eklenen);
  }

  /** `f`, yazmadan hemen önce o anki listeyle çalışır; aynı listeyi döndürürse hiçbir şey yazılmaz. */
  private degistir(f: (liste: Hatirlatici[], simdi: number) => Hatirlatici[]): Promise<void> {
    return (this.sira = this.sira
      .catch(() => {})
      .then(async () => {
        await this.hazirla();
        if (this.kapali) throw new Error('Oturum kapalı');
        const yeni = f(this.liste, this.simdi());
        if (yeni === this.liste) return;
        await atomikYaz(this.yol, yerelSifrele(JSON.stringify(yeni), this.anahtar));
        this.liste = yeni;
        this.b.degisti();
        this.yoklaVeKur();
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
